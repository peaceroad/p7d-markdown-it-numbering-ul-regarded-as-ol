# Comparison: List Attr Behavior in `markdown-it-attrs` and This Plugin

This document summarizes how list-related attrs are attached:

- in `markdown-it + markdown-it-attrs` (baseline), and
- in `markdown-it + markdown-it-attrs + @peaceroad/markdown-it-numbering-ul-regarded-as-ol`.

## Baseline Rule

`markdown-it-attrs` applies attr blocks (`{.class}`, `{#id}`, `{k=v}`, `{flag}`) to the nearest recognized block in that position.  
Attrs are not auto-promoted to an outer/root list.

## Example A: Plain nested bullet list (no conversion case)

Markdown:

```markdown
- Parent
    - Child1
    - Child2
    {.nested-end}
{.root-end}
```

HTML (`markdown-it-attrs` only):

```html
<ul>
<li>Parent
<ul class="root-end">
<li>Child1</li>
<li class="nested-end">Child2
</li>
</ul>
</li>
</ul>
```

HTML (with this plugin):

```html
<ul>
<li>Parent
<ul class="root-end">
<li>Child1</li>
<li class="nested-end">Child2
</li>
</ul>
</li>
</ul>
```

Result: same behavior.  
`{.nested-end}` attaches to nested child `<li>`, `{.root-end}` attaches to nested `<ul>`.

## Example B: Numbered marker conversion case

Markdown:

```markdown
- 1. Parent
    - a. Child1
    - b. Child2
    {.nested-end}
{.root-end}
```

HTML (`markdown-it-attrs` only):

```html
<ul>
<li>
<ol>
<li>Parent</li>
</ol>
<ul class="root-end">
<li>a. Child1</li>
<li class="nested-end">b. Child2
</li>
</ul>
</li>
</ul>
```

HTML (with this plugin):

```html
<ol type="1" class="ol-decimal" data-marker-suffix=".">
<li>Parent
<ol type="a" class="ol-lower-latin root-end" data-marker-suffix=".">
<li>Child1</li>
<li class="nested-end">Child2
</li>
</ol>
</li>
</ol>
```

Result: structure changes (`ul`/text markers become normalized `ol`), but attr anchoring rule is still nearest-block.  
No post-pass migration to a parent/root list is performed.

## Example C: Tail attrs after a `- 1.` list

Markdown:

```markdown
- 1. aaa
- 2. bbb
{.list-end}
```

HTML (`markdown-it-attrs` only):

```html
<ul>
<li>
<ol>
<li>aaa</li>
</ol>
</li>
<li>
<ol start="2" class="list-end">
<li>bbb</li>
</ol>
</li>
</ul>
```

HTML (with this plugin):

```html
<ol type="1" class="ol-decimal list-end" data-marker-suffix=".">
<li>aaa</li>
<li>bbb</li>
</ol>
```

Result: the plugin flattens list scaffolding, so the nearest target list is different; attrs stay nearest-block in both modes.

## Example D. Marker spans and explicit numbers

```md
- ① 甲
- ③ 乙 {value=9}
- ④ 丙
```

With `value` allowed, the second item gets `value="9"`. The visible spans read ①, ⑨, ⑩. The third item has no explicit HTML value, so it continues from 9. If the attribute filter excludes `value`, the source numbering remains ①, ③, ④. A list-level `start` works the same way. The Markdown markers still select the symbol family. Avoid assigning a contradictory `type` to a list with custom spans.

A list with `reversed` counts down. An omitted start uses the number of direct items. With nested lists, put a blank line before the attribute block to target the outer list.

```md
- ① 親
  - ① 子甲
  - ② 子乙
- ② 次

{reversed}
```

The outer labels read ② and ①. The inner labels remain ① and ②.

The host chooses the target and filters the original attribute names and values. On an ordered list and its direct items, the plugin matches accepted names without regard to ASCII case. The last accepted value overrides any generated or earlier value. Classes keep their first occurrence in order. The following labels read ⑧, ⑤, ④.

```md
- ① 受付
- ② 確認 {VALUE=5}
- ③ 完了
{START=8 REVERSED}
```

```md
- ③ 印刷
- ④ 製本

{START=8 start=4}
```

The result has a single `start="4"` and labels ④, ⑤. With `allowedAttributes: ['START']` it has `start="8"` and labels ⑧, ⑨. If neither name passes the filter, the generated start of 3 remains. This works with description lists enabled or disabled. Ordinary bullet lists keep the host's attribute behavior.

A rule running before `numbering_ul_phases` can already have set attributes on the list or item. The plugin treats inherited `START` and `VALUE` the same as inherited `start` and `value`. A non-one start or a restart written in the Markdown still takes precedence. For example, if a rule supplies `START=8` and the source uses ③ and ⑤, appending `{.note}` leaves both numbers intact. A later accepted `{start=4}` explicitly changes the start to 4.

An attribute value outside the range `-2147483648` through `2147483647` is ignored when calculating spans. An invalid `value` leaves the running counter unchanged. An invalid `start` uses the same initial number as an omitted one. Automatic counting stops at either limit. The original attributes from the host remain on the HTML tokens.

## Example E. Attributes inside a description

```md
- **用語** {#見出し}

  説明
  {.補足}

  続き
  {.一覧}
```

With `descriptionList: true`, the term receives `id="見出し"`, the first paragraph receives `class="補足"` and the generated `<dl>` receives `class="一覧"`. Replacing the blank line after the term with a Markdown hard break gives the same result. The plugin leaves lists generated by `markdown-it-deflist` alone. With custom delimiters, an unclaimed brace line stays in its description. Normal linkification and typographic replacements run once on the text.

## Example F. The first description paragraph

```md
- **初稿**\
  {.draft}

  内容を確認します。
```

The first description paragraph contains only an attribute. This keeps the bullet list intact, even with a blank line in place of the hard break. The host can apply the class to the original item or paragraph. To assign the class to the term, write `- **初稿** {.draft}` followed by a hard break and the description.

## Example G. A paragraph after a heading

```md
- **入稿**\
  原稿を印刷所に渡します。
  ## 仕様
  補足 {#draft ID=review #final .detail .detail}
  *注記*{.note}
```

The paragraph after the heading is visible even when the original bullet list was tight. The host can find its suffix before trailing emphasis, a link or an image. Attributes on the inline element stay there.

```html
<dl>
<dt>入稿</dt>
<dd>
<p>原稿を印刷所に渡します。</p>
<h2>仕様</h2>
<p id="final" class="detail">補足
<em class="note">注記</em></p>
</dd>
</dl>
```

## Registering strong-ja

With `markdown-it-attrs` 5.0.1 and `@peaceroad/markdown-it-strong-ja` 0.11.0, register the attribute plugin first.

```js
md.use(markdownItAttrs).use(strongJa).use(mditNumberingUl, { descriptionList: true })
```

```md
3. First
4. Next

{#steps start=8}
```

This order gives the list `id="steps"` and `start="8"`. In the reverse order, strong-ja can append an empty text token to a line containing `#`. The list rule in markdown-it-attrs expects a single text token, so the attributes can land on an empty paragraph after the list. The same happens without this numbering plugin.

Inside a generated `<dd>`, this plugin tracks attribute paragraphs belonging to a direct child list. If the host consumes the text but leaves the paragraph, the child receives the accepted attributes in either order.

## Block and inline rendering

Use `md.render()` for lists and standalone attribute lines. With `markdown-it-attrs` 5.0.1, `md.render('Body\n{.note}')` produces `<p class="note">Body</p>`. In `renderInline()` or `parseInline()` the same input has no block to receive the class. The companion plugin leaves the line visible and reports an error through `errorHandler` or the console. This occurs with the companion alone and with this plugin in either order. An inline target such as `**Body**{.note}` works in `renderInline()`.

## Notes

- Plugin order (`attrs -> plugin` vs `plugin -> attrs`) is expected to produce the same output for these covered list cases.
- `{attrs}` means a boolean attribute named `attrs` (`attrs=""`).  
  Use `{.attrs}` if you intend a CSS class.
