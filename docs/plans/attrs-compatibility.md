# Attribute compatibility review

Use `74223e7` as the baseline. The development setup uses markdown-it 15.2.1
with either `@peaceroad/markdown-it-attrs` 5.0.1-p7d.2 or
`markdown-it-attrs` 5.0.1. Install one attribute plugin per parser. Neither
package is a runtime dependency of the numbering plugin.

## Goals

- Let the active attribute plugin choose the target of ordinary list attributes
  and apply its own name and value filters. Compare each host with itself.
  See [list attribute examples](../markdown-it-attrs-list-behavior.md).
- Keep the numbering plugin responsible for counters, marker spans and the
  ownership of attributes on generated description lists.
- Preserve the three description modes. The default delegates to the host,
  `'parse'` supports trusted standalone input and `false` disables local
  description attribute handling.

## Checks before removing a workaround

1. Compare both registration orders with native lists, shorthand lists and
   three levels of nesting. Return from a child to its parent and vary the
   blank line before the group. Check actual attributes and visible numbers.
2. Exercise a term, a paragraph suffix, trailing lines and paragraphs after
   a child list or table. Check the first and last paragraphs, wrappers,
   mixed-case names, rejected values, custom delimiters and empty text tokens.
3. Disable one candidate at a time. Keep a focused regression for each real
   difference. Compare HTML and tokens including levels, source maps, breaks
   and restored methods. Check the no-attrs path separately.
4. Run `npm run test:all` and `npm run example`. For performance changes,
   compare the affected rules and full parses with alternating execution
   order on identical inputs. Keep timing thresholds out of the test suite.

## Decision record

### Keep both attribute plugins

Use the active `curly_attributes` rule. Avoid version checks and imports of
private helpers from either package. Disabling each of the following paths
independently changed output in at least one supported configuration.

- **List targets.** In `- ③ 親\n  - ⑤ 子\n- ④ 次\n{START=8}`, the fork
  selects the parent and upstream selects the child. Prepare both possible
  targets so the accepted attribute replaces the generated start on the
  actual owner. A blank line before the group selects the parent in both.
- **Description text.** Keep the strong pair around `**{name}**` while the
  host reads attributes. Protect `{{name}}` after a child list or table
  from upstream's block rule. A soft break before a literal group can
  still trigger an attribute rule on either host.
- **Paragraph suffixes.** Upstream can look past trailing emphasis in
  `本文 {#a ID=b #c}\n*注*`. The fork keeps the group visible. With either
  host, `本文 {#local}\n{.group}` needs separate targets for the paragraph
  and the generated description list.
- **Following paragraphs.** Keep track of the direct child list and check
  consumption before moving attributes. For example, an extra empty text
  token can cause upstream to put `{#child}` on a paragraph after the list.
  Never move an unrelated paragraph with visible content.

### Changes shared by both hosts

- A continuation such as `{name} 説明 {VALUE=8}` can end in an item attribute.
  Prepare the item when another group is possible. Let the host filter the
  spelling it received before normalizing accepted names and classes.
- After a table in a description, let the host handle an attribute-only
  paragraph. If a paragraph remains, normalize its accepted attributes.
- Ignore empty trailing text when looking for attribute targets. Keep actual
  spaces, escaped content and line breaks. Share the single-line path for
  all delimiters and use the recorded owner when moving attributes.
- Reuse the paragraph suffix check to decide whether delegation needs a
  temporary paragraph. A delimiter in the middle of `{名前} の説明` no longer
  causes an extra paragraph for a following `{.group}` line.

Regression cases live in `test/list-structure.js` and
`test/description-attributes.js`. Repeat the checks above when either
attribute plugin changes. Revisit the upstream-specific paths only after
checking the oldest supported version.
