import attrs from '@peaceroad/markdown-it-attrs'
import upstream from 'markdown-it-attrs'

// Keep one companion throughout a run, including the plain markdown-it controls.
export const useUpstream = process.argv.includes('--upstream-attrs')
export default useUpstream ? upstream : attrs
