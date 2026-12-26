# `enableLiteralNumberingFix` Notes (`false` default)

## Current Status

- `enableLiteralNumberingFix` default is `false` (legacy-compatible).
- `npm test` passes in default mode and with explicit `enableLiteralNumberingFix: true`.
- Only the opt-in installs the `numbering_literal` block rule. It can end a paragraph inside a list item so markdown-it can start a nested ordered list. The normal list parser produces the tokens and source maps.

## Which lines need bullets?

Use a Markdown bullet (`-`, `*` or `+`) before each extended marker, including circled numbers, kana, fullwidth digits, letters and Roman numerals. Both inputs below behave the same with either option value.

```md
- Parent
    ② Child two
    ③ Child three
```

Here, the circled numbers remain part of the parent paragraph. To create a child list starting at ②, add bullets.

```md
- Parent
    - ② Child two
    - ③ Child three
```

The second form also works with `- ア、本文` or `- （ア）本文`. The fullwidth punctuation allows the text to start immediately. If an earlier version recovered extended markers from plain lines, add bullets to preserve that list structure.

## How the indentation changes the input tokens

For a parent written as `- 1. Parent`, the bullet and number occupy five columns together. Compare these two inputs without a blank line.

```md
- 1. Parent
    2. Child
- 5. Next
```

With four spaces, markdown-it already creates two ordered items under the first bullet. Flattening promotes the first item, keeps the second in a child list starting at 2 and assigns 5 to the next parent. This works with either option value.

```md
- 1. Parent
     2. Child
- 5. Next
```

With five spaces, markdown-it leaves `2. Child` inside the parent paragraph. With `enableLiteralNumberingFix: true`, markdown-it ends the paragraph before `2. Child` and parses the child list. The next parent still starts at 5. Deeper items use their own marker positions, including multiple markers on the same source line.

## When recovery applies

With the default setting, the plugin keeps the paragraph boundaries that markdown-it produced. With `true`, it looks for a Markdown ordered marker after the first line of a paragraph inside a list item. A candidate needs 1–9 ASCII digits, a period or closing parenthesis, a space or tab and item text. The original indentation must fall within the parent marker width plus 0–3 spaces. A change from `.` to `)` starts a separate list. The parent width includes the actual spaces after each marker on that line. Tabs advance to the next four-column stop. If more than four columns of padding separate a number from its text, recovery leaves the paragraph alone to protect possible code.

Within that window a second number starts a deeper list only if it reaches the preceding item's text column. In this example both numbers are siblings, even though the second is indented one space further.

```md
- Parent
  2. First
   3. Next
```

The first item begins with `2. `, which occupies three columns. Moving the second marker three columns to the right of the first makes it a child. For a wider marker or deeper nesting, a number outside the original 0–3 column window is eligible only when it aligns exactly with the text column of an open numbered item. That column includes marker padding and tab stops. The host still determines the final levels.

```md
- Parent
    2. Child
       3. Grandchild
    4. Next child
```

Here the first child is indented four spaces and its text starts after seven. A marker at six or eight spaces is ambiguous, so recovery leaves this paragraph alone.

## Following blocks

```md
- 親
  2. 子
     1. 孫
  3. 次
```

With recovery enabled, `孫` belongs to `子` and `次` is its next sibling at the same level as `子`. The indentation of `1.` reaches the text column of `2. 子`. The same rule applies to a following bullet, quote or fenced code block. A quote can also start the item directly, as in `2. > 引用`.

A blank line followed by text aligned with the child content starts another paragraph of that child. For a code block, indent four more columns relative to the child content or use a fence. Text previously treated as code relative to the parent can become a child paragraph when this option is enabled.

## When recovery is skipped

The rule checks indentation in the block parser, before tokens reach core plugins. Possible code indentation and mixed numeric and extended markers prevent recovery. A potential reference definition also stops recovery if a change in indentation could expose it. This includes indented material after a blank line. For example, the final link below still points to `/original`.

```md
- Parent
  2. [ref]: /other

[ref]: /original

[ref]
```

A closed code span can contain `*` and an asterisk surrounded by spaces can denote multiplication. Both leave the break available for recovery. Horizontal rules such as `***` and `* * *` end the lookahead. An underline like `---` can belong to a setext heading, so it remains under host control.

During paragraph lookahead, the plugin uses markdown-it’s link destination and title helpers and checks whether emphasis marks can open or close. A closing parenthesis inside a title does not close the link, and two identical emphasis runs can both be opening marks. The plugin skips uncertain breaks without running inline rules a second time. The following examples remain intact.

```md
- See [step
    2. Verify
    here](/guide)

- [Guide](/doc "Section (A)
    2. Verify")

- **Outer **inner
    2. Verify** note**

- Parent
    2. One
    a. Another
```

The next two examples also stay in their original paragraphs.

```md
- Parent <em>note
    2. See also</em>

- Parent
    2. First child
       Continued text
    3. Second child
```

In the first example a split would put the two tags in different list items. The check skips paragraphs containing tag-like markup, even if the tags close on the same line or markdown-it escapes them. URI autolinks such as `<https://example.org>` remain eligible. The plugin leaves existing block boundaries alone, including a native `1.` that interrupts a paragraph.

In the second example the line after a number is a plain-text continuation with no blank line. Its owner is ambiguous even when the continuation is less indented. Use explicit bullets to keep the continuation with the first child.

```md
- Parent
    - 2. First child
         Continued text
    - 3. Second child
```

A change in delimiter starts another list. A blank line between siblings makes their list loose. Changing token markup later does not merge independent lists.

## Compatibility Snapshot (`false` vs `true`)

With markdown-it 15.2.1, `html: true` and all other plugin options at their defaults, toggling this option changes the HTML for 17 of 416 fixture cases. Counting each Markdown input once, 14 of 350 distinct inputs change. The breakdown below counts each case in `test/examples-*.txt` once, including inputs repeated in different files.

- `examples-default-14-repeated-numbers.txt` (`7`)
- `examples-option-literal-numbering-attrs-disabled.txt` (`1`)
- `examples-option-literal-numbering-attrs.txt` (`1`)
- `examples-option-literal-numbering-fix-disabled.txt` (`2`)
- `examples-option-literal-numbering-fix.txt` (`2`)
- `examples-option-literal-numbering-indent.txt` (`4`)

The two `-disabled` files repeat three inputs to record the plain-text output expected by default.

## Representative Example

[Markdown]

```md
- Parent
    2. Child one
    3. Child two
```

`false` (default):

```html
<ul>
<li>Parent
2. Child one
3. Child two</li>
</ul>
```

`true` (opt-in):

```html
<ul>
<li>Parent
<ol type="1" start="2" class="ol-decimal" data-marker-suffix=".">
<li>Child one</li>
<li>Child two</li>
</ol>
</li>
</ul>
```

## Operational Guidance

- Keep default `false` when HTML snapshot/backward-compat stability is required.
- Removing `token.map` in a core rule cannot undo the block parser’s decision. The separate shorthand conversion keeps the original nesting when it cannot verify that the outer bullet and number share a source line.
- Enable recovery per parser instance.

```js
md.use(mditNumberingUl, { enableLiteralNumberingFix: true })
```

- Treat switching between `false` and `true` as a breaking-output configuration change.

## Default-Flip Readiness

- Keep `false` for the current release line.
- Consider `true` only in a clearly announced breaking-output release.
- Before changing the default, commit a repeatable `false` vs `true` corpus-diff tool and retain explicit `false` legacy fixtures.
- Retain coverage for mixed spaces and tabs, blockquotes, HTML blocks, attribute order and missing maps.
- Re-run median performance comparisons on real document/book corpora. Synthetic paired measurements show ordinary lists are nearly neutral, multiline non-literal lists pay a modest scan cost, and documents containing many recovered literal candidates pay the expected token-construction cost.
