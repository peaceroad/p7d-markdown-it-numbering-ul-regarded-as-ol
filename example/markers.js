import { compiledTypes, getSymbolForNumber } from '../src/types-utility.js'

const titles = {
  decimal: '算用数字',
  'lower-latin': '英小文字',
  'upper-latin': '英大文字',
  'lower-roman': 'ローマ数字（小文字）',
  'upper-roman': 'ローマ数字（大文字）',
  'circled-decimal': '丸数字',
  'filled-circled-decimal': '黒丸数字',
  'squared-decimal': 'キーキャップ数字',
  'katakana-iroha': 'カタカナ（いろは順）',
  katakana: 'カタカナ（五十音順）',
  'japanese-informal': '漢数字',
  'fullwidth-decimal': '全角数字',
  'fullwidth-lower-roman': '全角ローマ数字（小文字）',
  'fullwidth-upper-roman': '全角ローマ数字（大文字）',
  'circled-lower-latin': '丸囲み英小文字',
  'circled-upper-latin': '丸囲み英大文字',
  'filled-circled-upper-latin': '黒丸囲み英大文字',
  'squared-upper-latin': '四角囲み英大文字',
  'filled-squared-upper-latin': '黒四角囲み英大文字',
  'lower-greek': 'ギリシャ小文字'
}

export default compiledTypes().map(({ name, patterns }) => {
  // Each symbol in a table shares the same set of prefixes and suffixes.
  const symbols = [1, 2, 3].map(n => getSymbolForNumber(name, n))
  const forms = patterns.filter(p => p.symbolIndex === 0).map(({ prefix, suffix }) => {
    const labels = symbols.map(symbol => prefix + symbol + suffix)
    const source = ['原稿を準備する', '図版を配置する', '校正する']
      .map((text, i) => `- ${labels[i]} ${text}`).join('\n')
    return { label: labels[0], source }
  })
  return { id: name, title: titles[name] ?? name, symbol: forms[0].label, forms }
})
