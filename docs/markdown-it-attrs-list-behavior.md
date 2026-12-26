# List attributes with markdown-it and this plugin

These examples compare markdown-it with an attribute plugin alone and with the numbering plugin added. The default examples use `@peaceroad/markdown-it-attrs` 5.0.1-p7d.2. We also test upstream `markdown-it-attrs` 5.0.1. Register one of the two.

## Baseline Rule

The active attribute plugin chooses where to apply `{.class}`, `{#id}`, `{k=v}` and `{flag}`. For ordinary lists, the numbering plugin keeps that choice. After a nested list, leave a blank line before an attribute group intended for the outer list.

## Example A: Plain nested bullet list (no conversion case)

Markdown:

```markdown
- Parent
    - Child1
    - Child2 {.nested-end}
{.root-end}
```

HTML (`markdown-it-attrs` only):

```html
<ul>
<li>Parent
<ul class="root-end">
<li>Child1</li>
<li class="nested-end">Child2</li>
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
<li class="nested-end">Child2</li>
</ul>
</li>
</ul>
```

Both configurations attach `{.nested-end}` to the last child item and `{.root-end}` to the nested list. If you move `{.nested-end}` onto a separate line immediately before `{.root-end}`, the fork preserves the first group as text. Upstream 5.0.1 applies it to the item.

## Example B: Numbered marker conversion case

Markdown:

```markdown
- 1. Parent
    - a. Child1
    - b. Child2 {.nested-end}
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
<li class="nested-end">b. Child2</li>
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
<li class="nested-end">Child2</li>
</ol>
</li>
</ol>
```

The numbering plugin converts the markers to ordered lists. The item and list classes stay on their respective targets.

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

Flattening removes the outer bullets, so the class now applies to the single ordered list.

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

When the source returns to a parent item, the fork can also identify the parent without a blank line.

```md
- ① 親
  - ① 子
- ② 次
{#steps start=8}
```

The fork applies both attributes to the parent. Its labels read ⑧ and ⑨, and the child remains ①. Upstream 5.0.1 targets the child here. A blank line before the attribute group selects the parent with either plugin.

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

The two attribute plugins can interpret a continuation line differently.

```md
- ① 親
- ③ 次
  {name} 説明 {VALUE=8}
```

The fork keeps `{name} 説明` as text and sets `value="8"` on the second item, which displays ⑧. Upstream 5.0.1 consumes the line as a list attribute, sets `name=""` on the list and leaves the item at ③. For the same item value with both plugins, put the suffix on a line that starts with ordinary text, such as `説明 {VALUE=8}`.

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

Leave a blank line after the table, then write `{.one .two}` on a single line to give the table both classes. Without the blank line, markdown-it can parse the group as a new row and the attributes can end up on a `<td>`. With a blank line and two attribute lines, the result depends on the attribute plugin.

```md
- **表**

  | 列 |
  |---|

  {.one}
  {.two}
```

The fork leaves `<p class="two">{.one}</p>` after the table. Upstream 5.0.1 gives the table `class="one"` and consumes both lines. The enclosing description list receives neither class.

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

The paragraph after the heading is visible even when the original bullet list was tight. The fork keeps the first attribute group visible because the paragraph continues. The class on the emphasis stays on the inline element.

```html
<dl>
<dt>入稿</dt>
<dd>
<p>原稿を印刷所に渡します。</p>
<h2>仕様</h2>
<p>補足 {#draft ID=review #final .detail .detail}
<em class="note">注記</em></p>
</dd>
</dl>
```

Upstream 5.0.1 treats the group before the emphasis as a paragraph attribute. In that case the paragraph opens with `<p id="final" class="detail">`. To get this result with either plugin, move the group to the end of the paragraph after a space.

## Registering strong-ja

With `@peaceroad/markdown-it-strong-ja` 0.12.0, you can register either attribute plugin before or after strong-ja. Both orders give the list below `id="steps"` and `start="8"` and leave no empty paragraph.

```js
md.use(markdownItAttrs).use(strongJa).use(mditNumberingUl, { descriptionList: true })
```

```md
3. First
4. Next

{#steps start=8}
```

If you still use strong-ja 0.11.0 with upstream `markdown-it-attrs` 5.0.1, register the attribute plugin first as shown above. In the reverse order, strong-ja 0.11.0 can append an empty text token to a line containing `#`. Upstream 5.0.1 expects a single text token and can put the attributes on an empty paragraph after the list. The fork ignores the extra token.

Inside a generated `<dd>`, this plugin tracks attribute paragraphs belonging to a direct child list. If the host consumes the text but leaves the paragraph, the child receives the accepted attributes in either order.

## Block and inline rendering

Use `md.render()` for lists and standalone attribute lines. Both attribute plugins render `Body\n{.note}` as `<p class="note">Body</p>`. In `renderInline()` and `parseInline()`, there is no block to receive the class. The fork leaves the line visible without an error. Upstream 5.0.1 on its own also leaves the line visible, but reports an error through `errorHandler` or the console. An inline target such as `**Body**{.note}` works with both.

## Notes

- Plugin order (`attrs -> plugin` vs `plugin -> attrs`) is expected to produce the same output for these covered list cases.
- `{attrs}` means a boolean attribute named `attrs` (`attrs=""`).  
  Use `{.attrs}` if you intend a CSS class.
