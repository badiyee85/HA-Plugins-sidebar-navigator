// Documentation contract, second half: a code change carries its docs in the same commit.
// `docs-in-sync.test.mjs` checks the version bump. This file checks every commit that is
// not yet on origin/main, so the gate fails BEFORE the push, not after.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'

import { checkDocs, commitsInRange } from '../.githooks/check-docs.mjs'

test('a plugin change without a CHANGELOG line is refused', () => {
  assert.equal(checkDocs(['desktop-plugin/desktop/plugin.js', 'tests/x.test.mjs']).length, 1)
  assert.equal(checkDocs(['desktop-plugin/plugin.yaml']).length, 1)
})

test('a plugin change with its CHANGELOG line passes', () => {
  assert.deepEqual(checkDocs(['desktop-plugin/desktop/plugin.js', 'CHANGELOG.md']), [])
})

test('a commit with no plugin file is not held up', () => {
  assert.deepEqual(checkDocs(['PROJECT.md']), [])
  assert.deepEqual(checkDocs(['tests/a.test.mjs', 'AGENTS.md']), [])
  assert.deepEqual(checkDocs([]), [])
})

test('every commit that origin/main does not have follows the rule', t => {
  let range
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', 'origin/main'], { stdio: 'ignore' })
    range = 'origin/main..HEAD'
  } catch {
    t.skip('no origin/main ref in this checkout')
    return
  }
  // Commits from before the rule existed do not hold its file. They are published history of the
  // public line, and a merge brings them into the range.
  const underRule = sha => {
    try {
      execFileSync('git', ['cat-file', '-e', `${sha}:.githooks/check-docs.mjs`], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  }
  const commits = commitsInRange(range).filter(commit => underRule(commit.sha))
  const failures = commits.flatMap(commit =>
    checkDocs(commit.files).map(problem => `${commit.sha.slice(0, 7)} ${commit.subject}: ${problem}`)
  )
  assert.deepEqual(failures, [])
})
