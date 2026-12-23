// markdown-it already removed the list indentation. Keep the remaining
// whitespace in text and multiline attribute values exactly as parsed.
export function processHtmlBlocks(state) {
  const tokens = state.tokens
  for (let i = 0; i + 1 < tokens.length; i++) {
    const token = tokens[i]
    if (token.type === 'html_block' && tokens[i + 1].type === 'list_item_close' &&
        token.content && !token.content.endsWith('\n')) {
      token.content += '\n'
    }
  }
}
