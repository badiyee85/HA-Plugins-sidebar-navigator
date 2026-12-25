// docs/FEATURES-ONE.md: every feature row names a test that exists, so no row can lose its proof unseen.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const rows = read('docs/FEATURES-ONE.md').split('\n')
  .map(line => line.match(/^\| (\d+) \| (.+) \| (public|preview|both|3\.0\.0|3\.1\.0) \| `([^`]+)` \| (.+) \|$/))
  .filter(Boolean)
  .map(([, no, feature, origin, file, name]) => ({ no: Number(no), feature, origin, file, name }))

test('the feature table is complete: numbered without a gap, from both lines', () => {
  assert.deepEqual(rows.map(row => row.no), rows.map((_, index) => index + 1))
  assert.ok(rows.length >= 105, `${rows.length} rows; a feature row may not disappear`)
  for (const origin of ['public', 'preview', 'both', '3.0.0', '3.1.0']) assert.ok(rows.some(row => row.origin === origin), origin)
})

test('every feature row names a test that exists', () => {
  const missing = rows.filter(({ file, name }) => {
    // A title in single quotes writes an apostrophe as \\'.
    const source = read(`tests/${file}`).replaceAll("\\'", "'")
    return !source.includes(name)
  })
  assert.deepEqual(missing.map(row => `${row.no} ${row.file}: ${row.name}`), [])
})
