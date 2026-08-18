import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const testFiles = [
  'performance-integrated.js',
  'performance-flattening.js',
  'performance-numbered-lists.js',
  'performance-description-lists.js',
  'performance-mixed-content.js'
]

const runTest = (testFile) => {
  return new Promise((resolve, reject) => {
    const testPath = join(__dirname, testFile)
    const child = spawn('node', [testPath], {
      stdio: 'inherit',
      cwd: process.cwd()
    })
    
    child.on('close', (code) => {
      if (code === 0) {
        resolve()
      } else {
        reject(new Error(`Test failed: ${testFile}`))
      }
    })
    
    child.on('error', (err) => {
      reject(err)
    })
  })
}

const runAllTests = async () => {
  try {
    for (const testFile of testFiles) {
      await runTest(testFile)
    }
  } catch (error) {
    console.error('Performance test suite failed:', error.message)
    process.exit(1)
  }
}

// Allow running individual tests
if (process.argv.length > 2) {
  const requestedTest = process.argv[2]
  const testFile = testFiles.find(file => file.includes(requestedTest))
  
  if (testFile) {
    runTest(testFile).catch(error => {
      console.error('Performance test failed:', error.message)
      process.exit(1)
    })
  } else {
    const availableTests = testFiles
      .map(file => file.replace('performance-', '').replace('.js', ''))
      .join(', ')
    console.error(`Unknown performance test "${requestedTest}". Available tests: ${availableTests}`)
    process.exit(1)
  }
} else {
  // Run all tests
  runAllTests()
}
