import assert from 'node:assert/strict'

// Check the block stream before the renderer hides level and source-map errors.
export function checkStructure(tokens, source) {
  const stack = []
  for (const token of tokens) {
    if (token.nesting < 0) {
      const frame = stack.pop()
      assert.equal(token.tag, frame?.open.tag, source)
      if (token.tag === 'p') assert.equal(token.hidden, frame.open.hidden, source)
      if (token.type === 'list_item_close') assert.equal(token.markup, frame.open.markup, source)
      if (frame.open.type === 'ordered_list_open' && frame.open._markerInfo) {
        assert.equal(frame.open._markerInfo.markers.length, frame.items, source)
      }
    }
    assert.equal(token.level, stack.length, token.type + ' in ' + source)
    const parent = stack.at(-1)
    if (token.type === 'list_item_open') parent.items++
    if (token.nesting >= 0 && token.map && parent?.open.map &&
        ['li', 'ol', 'ul', 'dl', 'dd', 'div'].includes(parent.open.tag)) {
      assert.ok(parent.open.map[0] <= token.map[0] && token.map[1] <= parent.open.map[1], source)
    }
    if (token.nesting > 0) stack.push({ open: token, items: 0 })
  }
  assert.equal(stack.length, 0, source)
}
