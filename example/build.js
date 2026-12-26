import { readFileSync, writeFileSync } from 'node:fs'
import MarkdownIt from 'markdown-it'
import attrs from '@peaceroad/markdown-it-attrs'
import numbering from '../index.js'
import catalog from './markers.js'
import samples, { markers } from './samples.js'

const plain = new MarkdownIt()
function render({ modes, forms, ...sample }) {
  const parsers = modes.map(({ options, attrs: attrOptions }) => {
    const md = new MarkdownIt().use(numbering, options)
    if (attrOptions) md.use(attrs, attrOptions)
    return md
  })
  const variants = forms.map(({ label, source }) => {
    const results = parsers.map(md => md.render(source))
    if (sample.symbol && results.some(html => !html.startsWith('<ol ') || !html.includes(`class="ol-${sample.id}"`))) {
      throw new Error(`Unexpected marker type for ${label} (expected ${sample.id})`)
    }
    return { label, source, original: plain.render(source), results }
  })
  return { ...sample, modes, forms: variants }
}

const examples = catalog.map(item => render({ ...item, group: 'マーカー一覧', modes: markers }))
let count = 0
for (const [group, items] of Object.entries(samples)) {
  for (const { source, ...item } of items) {
    examples.push(render({ ...item, group, id: String(++count), forms: [{ source }] }))
  }
}

// Embed the actual styles and output so the preview also works offline.
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const page = read('template.html')
  .replace('/* list styles */', () => read('../css/default.css') + '\n' + read('../css/counter-styles.css'))
  .replace('<!-- examples -->', () => JSON.stringify(examples).replaceAll('<', '\\u003c'))
const output = new URL('preview.html', import.meta.url)
writeFileSync(output, page)
const forms = catalog.reduce((total, item) => total + item.forms.length, 0)
console.log(`${catalog.length} marker types (${forms} forms) and ${count} examples written to ${output.href}`)
