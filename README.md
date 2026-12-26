# p7d-markdown-it-numbering-ul-regarded-as-ol

Markdown's default ordered list markers are limited. This plugin extends Markdown's unordered lists so they can use many kinds of ordered markers.

The optional description-list feature converts bullet lists into `<dl>` elements when each item starts with `**Term**` followed by two spaces, a backslash (`\`) or a blank line and a description.

For a quick start, see [Basic usage](#basic-usage) and the [default stylesheet](css/default.css). To compare all marker types, nested lists and description lists with plain markdown-it, run `npm run example` in a checkout with the dependencies installed and open `example/preview.html`. See the [example guide](example/README.md).

## Ordered lists conversion behavior

This plugin detects unordered lists that use number-like markers (for example `- a.`, `- ①`) and converts them into appropriate ordered lists (`<ol>`). During conversion the plugin also attaches informative attributes to the generated elements.

Code. Conversion of a lowercase Roman numeral list.

```
[Markdown]
- i. First item
- ii. Second item
- iii. Third item

[HTML]
<ol type="i" class="ol-lower-roman" data-marker-suffix=".">
<li>First item</li>
<li>Second item</li>
<li>Third item</li>
</ol>
```

### Supported Marker Types

The plugin supports the following marker types.

- **HTML Standard Markers (with `type` attribute)**
    - decimal: `1`, `2`, `3`, pattern: common
    - lower-latin: `a`, `b`, `c`, pattern: common
    - upper-latin: `A`, `B`, `C`, pattern: common
    - lower-roman: `i`, `ii`, `iii`, pattern: common
    - upper-roman: `I`, `II`, `III`, pattern: common
- **Custom Markers (with `role="list"`)**
    - circled-decimal: `①`, `②`, `③`, pattern: enclosed
    - filled-circled-decimal: `❶`, `❷`, `❸`, pattern: enclosed
    - circled-lower-latin: `ⓐ`, `ⓑ`, `ⓒ`, pattern: enclosed
    - circled-upper-latin: `Ⓐ`, `Ⓑ`, `Ⓒ`, pattern: enclosed
    - filled-circled-upper-latin: `🅐`, `🅑`, `🅒`, pattern: enclosed
    - squared-decimal: `1⃣`, `2⃣`, `3⃣`, pattern: enclosed
    - squared-upper-latin: `🄰`, `🄱`, `🄲`, pattern: enclosed
    - filled-squared-upper-latin: `🅰`, `🅱`, `🅲`, pattern: enclosed
    - fullwidth-lower-roman: `ⅰ`, `ⅱ`, `ⅲ`, pattern: fullwidth
    - fullwidth-upper-roman: `Ⅰ`, `Ⅱ`, `Ⅲ`, pattern: fullwidth
    - fullwidth-decimal: `０`, `１`, `２`, pattern: fullwidth
    - japanese-informal: `一`, `二`, `三`, pattern: fullwidth
    - katakana: `ア`, `イ`, `ウ`, pattern: fullwidth
    - katakana-iroha: `イ`, `ロ`, `ハ`, pattern: fullwidth
    - lower-greek: `α`, `β`, `γ`, pattern: common

Write each extended marker after a Markdown bullet (`-`, `*` or `+`) and a space. This applies at every nesting level. In the example below, markdown-it creates the child list and the plugin converts it to an ordered list.

```md
- 親
    - ア、子の長い項目
    - イ、別の長い項目
```

The marker pattern determines where the item text can start.

- `common` requires an ASCII space or tab after the separator, as in `- i. Item`, `- a) Item` or `- (i) Item`.
- `fullwidth` allows the text to follow `、`, `．` or `）` directly. Examples include `- ア、本文` and `- （ア）本文`. A space, tab or fullwidth space is optional here and required with an ASCII separator, as in `- ア) 本文`.
  - A digit immediately after a fullwidth decimal point keeps the text intact. For example, `- １．５倍` and `- ２０２６．１２．２０` stay bullets. To start an item with a number, write `- １． ２０２６年` or `- （１）２０２６年`.
- `enclosed` accepts a space, tab or fullwidth space before the text. Use `- ② 本文` or put `②` at the end of the line. The plugin leaves `- ②本文` unchanged.

Keycaps with and without the emoji variation selector U+FE0F are both accepted (`1️⃣` and `1⃣`). Spans preserve the spelling used for each item. ASCII and fullwidth decimal numbers can exceed 20. The explicit symbol tables cover circled numbers through 20, Japanese numerals through 二十, Roman letters through XXX and Roman numeral characters through Ⅻ. See the [marker definitions](listTypes.json) for all ranges.

### Attributes and markers

- The generated `<ol>` receives a `class` of the form `ol-<marker-name>`. For example, a `- a.` marker results in `class="ol-lower-latin"` on the `<ol>`.
- Standard HTML markers (decimal, latin, roman) produce an `<ol>` with a `type` attribute (for example `type="1"`, `type="a"`, `type="i"`). Custom markers (circled numbers, Katakana, Kanji, etc.) do not set a `type` attribute by default; instead the plugin emits `role="list"` on the `<ol>`.
- When the starting number is not `1`, the plugin adds a native `start` attribute to the `<ol>` for both standard and custom markers.
- When a marker separator is present, the plugin adds `data-marker-prefix` and/or `data-marker-suffix` attributes with the matched strings. These attributes are omitted if there is no prefix/suffix (or if the suffix is visually only whitespace). For example, `- a.` results in `data-marker-suffix="."`.
- For custom markers the plugin inserts the visible marker text inside a `span` with the configured `markerSpanClass` (default `li-num`). A marker on its own, such as `- ①`, produces `<li><span class="li-num" aria-hidden="true">①</span></li>`.
- When individual list item numbers jump, the plugin sets the native `value` attribute on the `li` element for both standard and custom markers.

### Structures

- The plugin checks the whole sequence when a letter could also be a Roman numeral. `i, i, j` selects lowercase Latin and preserves `9, 9, 10` through `start="9"` and a second `li` with `value="9"`. `i, ii, iii` and `i, v, x` keep Roman numbering.
- Explicit ASCII and fullwidth decimal markers can exceed nine digits, up to `2147483647`. A larger value stays in the item text so that the browser cannot silently restart the list at 1.
- For ambiguous kana, the plugin uses the order closest to consecutive numbering. Repeated symbols do not influence the distance. Ties favor the earlier starting position, so repeated `ア` selects gojuon order and repeated `イ` selects iroha order. A sequence like `ア、イ、エ` preserves the gap as `1, 2, 4`.
- Only the leading paragraph of each direct list item supplies a marker. Later paragraphs keep their text. Conversion requires a matching marker type in every item.
- Markdown-it parses `- 1.` as `ul > li > ol`. The plugin flattens this structure only when **every** bullet and its first native ordered marker start on the same source line. A bullet on its own line keeps the child items as siblings. The first ordered item supplies the parent number. Additional items become a nested list with independent numbering. The plugin keeps the outer source range and does not remove another prefix from the body, so version strings such as `1.2.3` survive.
- In this shorthand, switching between `.` and `)` starts a separate list, just as in ordinary Markdown. For example, `- 1. A` followed by `- 1) B` produces two lists starting at 1. Each list has its own paragraph spacing. Extended markers such as `- a.` and `- b)` still follow the marker type of the whole bullet list.
- A second explicit bullet, as in `- - 1. First` or `- - ① First`, starts an independent list. The outer `<ul>` remains in place when the inner bullets become an `<ol>`.
- A marker on a line by itself preserves the line break and any fullwidth spaces at the beginning of the next line. Two trailing ASCII spaces or a backslash immediately after an enclosed marker create a Markdown hard break. HTML blocks retain all indentation left by markdown-it, including spaces inside multiline attribute values.
- A flattened `- 1.` list follows the same paragraph rules as a single `1.` list. A blank line between items or between direct blocks in any item makes the whole list loose. Every item's direct paragraphs then have `<p>` tags. A blank line before a child list affects the parent list. Blank lines inside one child list affect only that list. If switching from `- 1.` to `- 2)` splits a child list, a blank line between the two lists makes their parent loose. Link reference definitions and Setext heading underlines count as content.
- If `- 1.` has no text, a blank line can end the inner numbered item while an indented paragraph still belongs to the outer bullet. Flattening keeps that paragraph in the item. With a bare `1.` and the same intervening blank line, markdown-it can place the paragraph outside the list.
- When every marker represents 1, the list counts up from one. This also applies to repeated first symbols like `①`. Mixed sequences keep their explicit values, including restarts such as `①, ①, ③`. For Roman letters, the input table ends at XXX. Automatically generated spans can continue to MMMCMXCIX (3999). Beyond the supported range of a symbol family, spans display decimal numbers.
- The active attribute plugin chooses the target after list conversion. After a nested list, leave a blank line before a group intended for the outer list. On an `<ol>` or its direct `<li>`, the last accepted explicit value overrides earlier and generated values. The host filters names and values before ASCII case folding. For example, `{START=8 start=4}` produces a single `start="4"`. Class names are combined in order without duplicates.
- For attributes such as `{#steps start=8}`, see [Choosing an attribute plugin](#choosing-an-attribute-plugin).
- Marker spans follow the final `start`, `reversed` and `value`. A reversed list without a valid `start` counts down from its direct item count. A `type` override does not change the symbol family chosen from Markdown. See the [attribute examples](docs/markdown-it-attrs-list-behavior.md).

### Source map behavior

The flattener uses `token.map` to verify the same-line shorthand and preserve blank lines. If the outer item or its first ordered list lacks a start line, the plugin preserves the nesting. Explicit extended markers such as `- ① A` still work without maps.

These two items stay at the same depth inside a single outer bullet.

```md
-
  1. First child
  2. Second child
```

For custom markers, load the [default CSS](#default-css-for-span-markers) or enable `hasListStyleNone` to prevent duplicate labels.

### Behavior customization

Pass boolean options as `true` or `false`. Registration throws a `TypeError` for non-boolean values such as `"false"` on boolean options. Omitted options and `undefined` use the defaults. Extra fields in a shared configuration are ignored.

- `unremoveUlNest` (boolean) — If `true`, preserve the original `ul > li > ol` nesting instead of flattening into `ol > li`.
- `alwaysMarkerSpan` (boolean) — Wrap markers in a `<span>` (class `markerSpanClass`, default: `li-num`). When markers are rendered as custom markers the plugin emits `role="list"` and does not set a `type` attribute on the `<ol>`. Paired parentheses stay together even with the default marker settings. Items starting with a nested list, quote or code block get their own marker before that block.
- `useCounterStyle` (boolean) — Use CSS for marker appearance. Keep the generated class and native `start`/`value`, and skip marker spans, `type`, `role` and marker-hiding styles. A marker by itself leaves no empty paragraph unless the paragraph itself has attributes. An ID moved to the `<li>` by the attribute plugin does not keep an empty `<p>` visible. This setting takes precedence over `alwaysMarkerSpan` and `hasListStyleNone`. See the [optional CSS example](#optional-css-counter-styles).
- `markerSpanClass` (string) — Specify the class name applied to the marker `<span>` (default: `li-num`).
- `hasListStyleNone` (boolean) — When the plugin emits `role="list"`, also add `style="list-style: none;"` to the `<ol>`.
- `omitMarkerMetadata` (boolean) — If `true`, omit the `data-marker-prefix` / `data-marker-suffix` attributes.
- `addMarkerStyleToClass` (boolean) — Append parenthesis information to classes for native decimal, Latin and Roman types (for example `ol-decimal-with-round-round`). Custom classes such as `ol-katakana` stay the same. Use `data-marker-prefix` and `data-marker-suffix` for their punctuation. The default is `false`.
- `enableLiteralNumberingFix` (boolean, default `false`) — Allow an indented number like `2. Child` or `2) Child` to interrupt a paragraph inside a list item. The number needs 1–9 ASCII digits followed by the separator, a space or tab and item text. The marker must start within 0–3 columns of the parent content column.
  - Extended markers such as `②`, `ア、` and `(i)` always require a bullet. If you relied on the option to recover an indented `② Child`, write `- ② Child` instead.
  - A deeper number outside the initial indentation window must line up with an open item's text column. Once the paragraph ends, markdown-it parses the list. Indented grandchildren, quotes, fences and later paragraphs use the new item’s content column. This can change where a following indented code block starts.
  - Recovery leaves a paragraph intact if it contains an HTML tag, might split inline markup or mixes marker types. It also skips ambiguous plain-text continuations and possible reference definitions that could change links elsewhere. Write `- 2. Child` for an explicit child with continuation text.
  - Enabling this option can change HTML snapshots. See [literal numbering and indentation](docs/enable-literal-numbering-fix.md) for examples and the fixture comparison.

## Description lists conversion behavior

When `descriptionList` or `descriptionListWithDiv` is enabled, the plugin converts specially formatted bullet lists into HTML description lists (`<dl>`).

- Each direct list item must start with a `**Term**` line. Nested bullet lists qualify independently, even inside an ordinary parent list.
  - The host inline parser must produce a single outer `strong` pair. `**用語 *英語***` becomes `<dt>用語 <em>英語</em></dt>`. `**前** と **後**` stays a bullet. Disabling emphasis disables this recognition. If you use `@peaceroad/markdown-it-strong-ja`, the plugin reuses the same parsed tokens. No additional plugin is required.
  - The term must be nonempty and touch both `**` delimiters. An item such as `- ** Term**` or `- **Term **` keeps the whole list as bullets. A nested term cannot qualify the parent item.
  - If the description continues on the next line without a blank line, the Term line must end with two ASCII spaces (a Markdown line-break) or a backslash `\`. Inline `{.attrs}` immediately after the term are allowed.
  - A description may start with a paragraph, list, blockquote, fenced or indented code block, or table. Separate the term from the block with a blank line or an explicit break. The host must recognize the block at that indentation. Use a blank line before indented code.
  - If the first description paragraph consists entirely of recognized attributes, the whole bullet list stays a `<ul>`. This also applies when a later paragraph has text or a filter rejects every attribute. Put term attributes on the term line, as in `**Term** {.note}`. A companion attribute plugin can still process the original bullets.
  - Same-line descriptions such as `- **Term** Description` are not converted.
  - Same-line backslash forms such as `- **Term**\ Description` are also not converted (the hard break marker must be followed by an actual newline).
  - By default, the [attribute plugin you register](#choosing-an-attribute-plugin) handles term attributes (`descriptionListAttrs: 'delegate'`). Prefer a single group such as `**Term** {.a #id data-x=1}`. The plugin also accepts adjacent groups such as `**Term** {.a} {#id}`.
  - Attr-like braces are kept as description text only when they are not valid description-list attrs. With either attribute plugin, forms like `{foo}` and `{文}` can be boolean attributes. With `descriptionListAttrs: false` and no attribute plugin they remain text.

In the conversion the `**Term**` line becomes a `<dt>` and the subsequent lines become the corresponding `<dd>`.

Descriptions use normal inline Markdown parsing for both explicit breaks and blank lines. Inside a code span, markdown-it turns a line ending into a space and preserves the remaining indentation. Use a fenced code block for literal line breaks. Every paragraph directly inside a `<dd>` has a visible `<p>`, including a paragraph after a heading or a fence. Nested lists keep their own tight or loose paragraph layout.

For a numbered description starting at 2, use a blank line after the term or write explicit bullets. A hard break followed by a bare `2.` stays in the paragraph even when recovery is enabled.

```md
- **Steps**\
  - 2. Prepare
  - 3. Run

- **Source**

  > A quotation can be the entire description.
```

Consecutive attribute-only lines at the end of the description apply to the description list. The single block `{.x .y}`, adjacent blocks `{.x} {.y}` and two separate lines have the same effect. A normal newline, two trailing spaces and a backslash all work between attribute lines. Only consumed lines lose their separating breaks. The active attribute plugin decides how to read names such as `{.C++}`.

Term-line attributes such as `{#見出し}` belong to `<dt>`. Put them after the closing `**`. In `- **{name}** {#parameter}`, the term is the literal text `{name}` and its ID is `parameter`. With either attribute plugin, inline attributes on links inside the term still belong to the link.

An attribute line at the end of an earlier paragraph belongs to that `<p>`. A separate attribute-only paragraph in the middle stays a separate paragraph. With delegation, `Description {.local}` followed by a final `{.group}` line puts `local` on the paragraph and `group` on the list. Both explicit-break and blank-line descriptions use these rules.

Keep each description-list attribute group in plain text. When emphasis or a character reference splits a group across inline tokens, both `'delegate'` and `'parse'` leave it in the description. On the term line this prevents conversion. For example, use `{title="A & B"}` for a literal ampersand. Markdown parses `{title="A &amp; B"}` and `{title="A *B*"}` into multiple tokens.

Inside a description, a run of attribute-only paragraphs directly after a child `<ul>`, `<ol>` or generated `<dl>` belongs to that child. Blank lines between the paragraphs are fine. A paragraph with text ends the run. For example, `{.steps}` followed by a blank line and `{start=8}` sets the class and starting number on the same child `<ol>`. Leave a blank line and return to the outer bullet’s indentation to target the generated `<dl>`.

With the default brace delimiters, `{.x .y}`, `{.x} {.y}` and two consecutive lines containing `{.x}` and `{.y}` work at either level. With custom delimiters, including `BEGIN` and `END`, use one block per line.

With `descriptionListAttrs: 'parse'` alone, the built-in parser handles these paragraphs after a child list as well as those following a generated `<dl>`. When either attribute plugin is active, it handles the paragraphs following each list with its configured filters. In `'parse'` mode the built-in parser still handles term attributes and trailing attribute lines in a description.

To apply attributes to a table, leave a blank line after the table and write a single group such as `{.wide #results}` on the next line. Without the blank line, markdown-it can read the group as another table row. The two attribute plugins [handle multiple attribute lines differently](docs/markdown-it-attrs-list-behavior.md#example-e-attributes-inside-a-description).

Inside a converted description, a paragraph such as `{name} is a placeholder {#local}` after a child list or table keeps its text. With delegation, `local` becomes the paragraph ID and a final `{.group}` line sets the description list class. Lists and tables outside converted descriptions follow the active attribute plugin’s rules.

```md
- **Parent**\
  - **Child**\
    Details
    {.child}

{.outer}
```

### Description list options

- `descriptionList` (boolean) — Enable conversion of `**Term**` list patterns into `<dl>` description lists.
- `descriptionListWithDiv` (boolean) — Wrap `<dt>/<dd>` pairs in a `<div>` when enabled. This option also enables description-list conversion even when `descriptionList` is `false`.
- `descriptionListDivClass` (string) — Class applied to the wrapper `<div>` when `descriptionListWithDiv` is enabled (empty string disables the class).
- `descriptionListAttrs` controls how description-list attributes are handled.
  - `'delegate'` (default) passes attributes to the registered attribute plugin. Descriptions without attributes work without a companion plugin.
  - `'parse'` reads description-list attributes with the built-in parser. It bypasses the companion's `allowedAttributes` and `allowedAttributeValues` filters for the syntax it consumes. Choose `'delegate'` if you rely on those filters.
  - `false` disables special handling and migration of description-list attributes. Other plugins can still interpret the syntax.

### Choosing an attribute plugin

You can convert lists without installing an attribute plugin. To use attributes such as `{#steps start=8}` on ordered lists or delegate description-list attributes, register **one** of the following packages per markdown-it instance.

- Use `@peaceroad/markdown-it-attrs` 5.0.1-p7d.2 to match the examples and the offline preview. This fork recognizes a [return to the parent list](docs/markdown-it-attrs-list-behavior.md#example-d-marker-spans-and-explicit-numbers).
- If you already use upstream `markdown-it-attrs` 5.0.1, you can keep it. Import `markdownItAttrs` from `'markdown-it-attrs'` in the example below. After a nested list, leave a blank line before an attribute paragraph for the parent list.

You can [register `@peaceroad/markdown-it-strong-ja` 0.12.0 before or after the attribute plugin](docs/markdown-it-attrs-list-behavior.md#registering-strong-ja). In both orders, a separate attribute paragraph after an ordered list applies to that list.

With either package, keep `descriptionListAttrs` at its default of `'delegate'`. This example allows only `class` and `id`. To accept `start=8` as well, add `'start'` to `allowedAttributes`.

```js
import mdit from 'markdown-it'
import mditNumberingUl from '@peaceroad/markdown-it-numbering-ul-regarded-as-ol'
import markdownItAttrs from '@peaceroad/markdown-it-attrs'

const md = mdit()
  .use(mditNumberingUl, { descriptionList: true })
  .use(markdownItAttrs, { allowedAttributes: ['class', 'id'] })
```

Put each attribute-only paragraph at the indentation of the list it belongs to. Several consecutive paragraphs at the same level can target the same generated `<dl>`.

Use `'parse'` for trusted Markdown when you want term and list attributes without a companion plugin. It accepts brace groups such as `{.term #index}` and `{title='a}b'}`. It leaves ordinary inline attributes such as `Description {.local}` in the text. The following example puts `term` on `<dt>` and `glossary` on `<dl>`.

```js
const md = mdit().use(mditNumberingUl, {
  descriptionList: true,
  descriptionListAttrs: 'parse'
})
const html = md.render('- **Index** {.term}\n\n  A list of terms.\n  {.glossary}')
```

### Repeated attributes on a description list

When several attributes target the same element, the last accepted value wins. This applies to `id`, `title`, `style` and other single values. Classes keep their first occurrence in source order. Attribute names match without ASCII case distinctions. ID and class values retain their case. An empty ID or an ID containing ASCII whitespace does not replace a valid ID.

```md
- **Manuscript** {#draft .term .term ID=final}\
  Text for printing.
  {.glossary #notes}

{.glossary .print #guide}
```

With the default delimiters and no filters, the result includes `<dt id="final" class="term">` and `<dl class="glossary print" id="guide">`. With `'delegate'` and `allowedAttributeValues: ['draft', 'notes']`, only `id="draft"` and `id="notes"` survive. The host applies its filters to the supplied names and values before the plugin combines them.

The same rules apply to attribute paragraphs following a direct child list in a description. When either attribute plugin handles a suffix on a description paragraph or a direct child item, the host still selects the target element. For example, `Body {#a ID=b}` gives that paragraph `id="b"`. With `'parse'` alone, this inline suffix stays in the body. With `descriptionListAttrs: false`, the host handles ordinary description attributes. Ordered lists still follow the [numbering rules](#structures).

Choose unique IDs across the document. The plugin leaves IDs on separate elements independent, including a term and its enclosing list.

## Examples: Ordered Lists

HTML standard marker conversion (markers that set the `type` attribute). The plugin also accepts `)` as a separator in place of `.`:

```
[Markdown]
- A) First
- B) Second
- C) Third

[HTML]
<ol type="A" class="ol-upper-latin" data-marker-suffix=")">
<li>First</li>
<li>Second</li>
<li>Third</li>
</ol>
```

Custom marker conversion example:

```
[Markdown]
- ① First
- ② Second
- ③ Third

[HTML]
<ol role="list" class="ol-circled-decimal">
<li><span class="li-num" aria-hidden="true">①</span> First</li>
<li><span class="li-num" aria-hidden="true">②</span> Second</li>
<li><span class="li-num" aria-hidden="true">③</span> Third</li>
</ol>
<!-- Load css/default.css inside a .numbering-lists wrapper to hide duplicate markers. -->
```

Standard numeric markdown is converted as usual:

```
[Markdown]
1. First item
2. Second item

[HTML]
<ol type="1" class="ol-decimal" data-marker-suffix=".">
<li>First item</li>
<li>Second item</li>
</ol>
```

For lists written in the `- 1.` style this plugin flattens the default `ul > li > ol` nesting into a single `ol > li` structure to match other conversion patterns:

```
[Markdown]
- 1. First item
- 2. Second item
- 3. Third item

[HTML]
<ol type="1" class="ol-decimal" data-marker-suffix=".">
<li>First item</li>
<li>Second item</li>
<li>Third item</li>
</ol>
```

Nested lists are supported as well:

```
[Markdown]
- ② First item
    - i. Subitem A
    - iii. Subitem C
- ④ Second item

[HTML]
<ol role="list" start="2" class="ol-circled-decimal">
<li><span class="li-num" aria-hidden="true">②</span> First item
<ol type="i" class="ol-lower-roman" data-marker-suffix=".">
<li>Subitem A</li>
<li value="3">Subitem C</li>
</ol>
</li>
<li value="4"><span class="li-num" aria-hidden="true">④</span> Second item</li>
</ol>

[Markdown]
- 1. Parent item
    - a. Child item A
    - b. Child item B
- 2. Another parent

[HTML]
<ol type="1" class="ol-decimal" data-marker-suffix=".">
<li>Parent item
<ol type="a" class="ol-lower-latin" data-marker-suffix=".">
<li>Child item A</li>
<li>Child item B</li>
</ol>
</li>
<li>Another parent</li>
</ol>
```

A blank line inside the first item of a flattened list also gives the second item a paragraph wrapper.

```
[Markdown]
- 1. Parent

     Details
- 2. Next

[HTML]
<ol type="1" class="ol-decimal" data-marker-suffix=".">
<li>
<p>Parent</p>
<p>Details</p>
</li>
<li>
<p>Next</p>
</li>
</ol>


[Markdown]
- a. First item

- b. Second item

[HTML]
<ol type="a" class="ol-lower-latin" data-marker-suffix=".">
<li>
<p>First item</p>
</li>
<li>
<p>Second item</p>
</li>
</ol>


[Markdown]
- a. First item first paragraph.

    First item second paragraph.

- b. Second item first paragraph.

    Second item second paragraph.

[HTML]
<ol type="a" class="ol-lower-latin" data-marker-suffix=".">
<li>
<p>First item first paragraph.</p>
<p>First item second paragraph.</p>
</li>
<li>
<p>Second item first paragraph.</p>
<p>Second item second paragraph.</p>
</li>
</ol>
```

## Examples: Description Lists

When description lists are enabled the plugin can convert the following patterns:

```
[Markdown]
- **Term 1**

  Description text for term 1
- **Term 2**

  Description text for term 2

[HTML]
<dl>
<dt>Term 1</dt>
<dd>
<p>Description text for term 1</p>
</dd>
<dt>Term 2</dt>
<dd>
<p>Description text for term 2</p>
</dd>
</dl>

[Markdown]
- **Term 1**\
Description text for term 1
- **Term 2**\
Description text for term 2

[HTML]
<dl>
<dt>Term 1</dt>
<dd>
<p>Description text for term 1</p>
</dd>
<dt>Term 2</dt>
<dd>
<p>Description text for term 2</p>
</dd>
</dl>

[Markdown]
- **Term 1**

    Description 1, line 1.

    Description 1, line 2.

- **Term 2**

    Description 2, line 1.

    Description 2, line 2.

[HTML]
<dl>
<dt>Term 1</dt>
<dd>
<p>Description 1, line 1.</p>
<p>Description 1, line 2.</p>
</dd>
<dt>Term 2</dt>
<dd>
<p>Description 2, line 1.</p>
<p>Description 2, line 2.</p>
</dd>
</dl>
```

## Install

```pwsh
npm install @peaceroad/markdown-it-numbering-ul-regarded-as-ol
```

## Basic usage

```js
import mdit from 'markdown-it'
import mditNumberingUl from '@peaceroad/markdown-it-numbering-ul-regarded-as-ol'

const md = new mdit()
md.use(mditNumberingUl)

const html = md.render(`- a. First\n- b. Second`)
console.log(html)
```

### Default CSS for span markers

Custom markers and `alwaysMarkerSpan: true` use a visible `<span>` and `role="list"`. The plugin does not load CSS automatically. Load [default.css](css/default.css) from the package and wrap the rendered Markdown in a `numbering-lists` container. Adjust the stylesheet URL to match your public assets.

```html
<link rel="stylesheet" href="css/default.css">
<div class="numbering-lists">
  <!-- Insert the rendered HTML here. -->
</div>
```

The stylesheet uses `:has()` to hide browser markers only when the list's own items have marker spans. A native parent keeps its numbers even if it has `role="list"` or its children use spans. If you change `markerSpanClass`, update the `.li-num` selectors to match. For browsers without `:has()`, use `hasListStyleNone` to avoid duplicate markers.

The stylesheet aligns wrapped text beside the marker. It reserves `2.5em` for enclosed symbols such as `①`, `4.5em` for Japanese numerals and fullwidth digits, and `3.5em` otherwise. This accommodates a later `（十一）` even when the first marker is `一、`. Set `--numbering-gutter` on the container or a specific list to accommodate wider spans. Long native numbers may need extra `padding-inline-start` on the list.

The same stylesheet makes description terms bold and groups each term with its description. These rules apply to all description lists inside `.numbering-lists`. To combine this formatting with `useCounterStyle: true`, load both stylesheets and use both wrapper classes.

If you only need to hide duplicate markers, `hasListStyleNone` adds `style="list-style: none;"` on the affected lists without an external stylesheet.

```js
md.use(mditNumberingUl, { hasListStyleNone: true })
```

### Optional CSS counter styles

With `useCounterStyle: true`, load [counter-styles.css](css/counter-styles.css) in your page and wrap the rendered output in an element with the class `numbering-counters`. Use a fresh markdown-it instance for this configuration.

```js
const md = mdit().use(mditNumberingUl, { useCounterStyle: true })
const html = md.render('- （ア）甲\n- （イ）乙')
```

```html
<div class="numbering-counters">
  <!-- Insert the rendered HTML here. -->
</div>
```

The example maps the default classes of all 20 marker types. It uses fixed symbol tables for finite sets, numeric digits for fullwidth decimals and decimal fallback beyond each table. It includes punctuation examples for `ア、` and `（ア）`. Keep `addMarkerStyleToClass` and `omitMarkerMetadata` at their defaults when using these selectors. See [MDN on counter systems](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@counter-style/system) to adapt them.

Only the first item's prefix and suffix appear on `<ol>`. Use consistent punctuation within a list when styling it with CSS. To preserve different markers on individual items, use `alwaysMarkerSpan: true` with `useCounterStyle: false` and the span CSS above.

Register this plugin only once per `markdown-it` instance. A second registration fails fast because running the conversion pipeline twice on the same token stream would corrupt already-converted lists.

## Local checks

Run `npm test` for fixtures and focused regression tests. Run `npm run test:combinations` separately for deterministic comparisons of three-level lists, paragraph visibility, block ranges, counters, filtered numbering attributes, indentation, and description attribute ownership. Both commands use the scoped attrs package. Run `npm run test:upstream` to repeat both suites with upstream attrs 5.0.1. `npm run test:all` runs both configurations followed by `npm run perf`.
