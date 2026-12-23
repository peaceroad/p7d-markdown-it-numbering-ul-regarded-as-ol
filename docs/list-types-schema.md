# `listTypes.json` schema

`listTypes.json` is the human-editable source of truth for marker recognition and native HTML list-type mapping. Runtime code validates the file at module initialization, then compiles regexes, symbol-index maps, and leading-character buckets once.

## Top-level fields

- `schemaVersion`: currently `1`.
- `types`: marker types in detection-priority order. Array order is the final tiebreaker.
- `patternGroups`: reusable prefix, suffix, and spacing rules.

## Marker type fields

Every type requires:

- `name`: unique output name used by the generated `ol-<name>` class.
- exactly one marker source:
  - `numeric: true` for decimal values from `0` through `2147483647`, the maximum positive HTML list counter supported by the plugin,
  - `symbols` for explicit or irregular finite sequences;
  - `range` for a continuous Unicode code-point range.
- `start`: number represented by the first symbol or range character.
- `pattern`: the name of one entry in `patternGroups`.

Optional fields:

- `fullwidthDigits: true` selects fullwidth digits for a `numeric: true` type. Decimal types use ASCII digits by default. The parser normalizes only the matched digits and emits the corresponding digit form in spans.
- `htmlType`: one of `1`, `a`, `A`, `i`, or `I`. Its presence makes the marker a native HTML ordered-list type; omission makes it a custom span-rendered type.
- `contextSequence: true`: include an explicit `symbols` sequence in list-wide ambiguity resolution. When one ambiguous symbol repeats, the sequence where that symbol occurs earliest wins; array order breaks ties.

### Numeric example

```json
{
  "name": "decimal",
  "numeric": true,
  "start": 0,
  "pattern": "common",
  "htmlType": "1"
}
```

### Explicit sequence example

Use `symbols` when values are irregular, finite, non-contiguous, or culturally defined:

```json
{
  "name": "katakana",
  "symbols": ["ア", "イ", "ウ"],
  "start": 1,
  "pattern": "fullwidth",
  "contextSequence": true
}
```

Each `symbols` entry is literal marker text. The runtime escapes entries when compiling the matcher. For keycap digits, store the digit followed by U+20E3. The matcher also accepts U+FE0F before U+20E3. Pass the source marker to `getSymbolForNumber` to preserve the variation selector in spans.

### Unicode range example

Use `range` only when every code point from the first character through the last character belongs to the same sequence:

```json
{
  "name": "filled-squared-upper-latin",
  "range": ["🅰", "🆉"],
  "start": 1,
  "pattern": "enclosed"
}
```

Finite custom ranges stop at the declared endpoint. Native Latin `htmlType` values continue past `z` as `aa`, `ab`, and so on to match ordered-list numbering. Roman `htmlType` values can generate labels through 3999. The input matcher still uses the declared Roman symbols.

## Pattern groups

Each pattern has string `prefix` and `suffix` fields plus one spacing mode:

- `half` requires an ASCII space or tab.
- `both` accepts an ASCII space, tab or fullwidth space and requires at least one.
- `none_or_both` allows text immediately after a suffix. A marker without a suffix still requires a space, tab, fullwidth space or line ending.

The matcher treats a fullwidth decimal digit sequence followed by `．` and another ASCII or fullwidth digit as ordinary text. A space after `．` makes the list boundary explicit.

## Editing checklist

1. Keep type names and pattern-group names unique.
2. Use exactly one of `numeric`, `symbols`, or `range`.
3. Prefer explicit `symbols` for any sequence with gaps or exceptions.
4. Verify a Unicode `range` against the Unicode NamesList before extending it.
5. Add detection, number calculation, first/last value, and out-of-range tests.
6. For overlapping sequences, add repeated-marker and consecutive-marker tests.
7. Keep the [CSS example](../css/counter-styles.css) aligned with the marker classes, start offsets and symbol order. `test/list-structure.js` checks the CSS against the type utilities.
8. Run `npm test` and `npm run perf`.
