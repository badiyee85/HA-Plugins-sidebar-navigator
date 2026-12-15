#!/usr/bin/env node
// Docs-with-code gate. Rule (the owner, 2026-12-15): no code change reaches git without documentation.
//
// A commit that changes the plugin (anything under desktop-plugin/) must change CHANGELOG.md in the
// same commit. A version bump needs the larger set that tests/docs-in-sync.test.mjs checks.
// A commit that changes no plugin file (docs, tests, tooling) is not held up.
//
//   node .githooks/check-docs.mjs --staged        check the files staged for the next commit
//   node .githooks/check-docs.mjs --range A..B    check every commit in the range, one by one
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const PLUGIN_FILE = /^desktop-plugin\//
const CHANGELOG = 'CHANGELOG.md'

/** Pure rule. `files` is the list of paths one commit changes. Returns a list of problems. */
export function checkDocs(files) {
  const touchesPlugin = files.some(file => PLUGIN_FILE.test(file))
  if (touchesPlugin && !files.includes(CHANGELOG)) {
    return [`desktop-plugin/ changed but ${CHANGELOG} did not. Add a line for this change in the same commit.`]
  }
  return []
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).split('\n').filter(Boolean)

/** Each commit in a range with its changed files. */
export function commitsInRange(range) {
  return git('rev-list', '--reverse', range).map(sha => ({
    sha,
    subject: git('log', '-1', '--format=%s', sha)[0] ?? '',
    files: git('diff-tree', '--root', '--no-commit-id', '--name-only', '-r', sha)
  }))
}

function main(argv) {
  const problems = []
  if (argv[0] === '--staged') {
    for (const problem of checkDocs(git('diff', '--cached', '--name-only'))) problems.push(problem)
  } else if (argv[0] === '--range' && argv[1]) {
    for (const commit of commitsInRange(argv[1])) {
      for (const problem of checkDocs(commit.files)) problems.push(`${commit.sha.slice(0, 7)} ${commit.subject}: ${problem}`)
    }
  } else {
    console.error('usage: check-docs.mjs --staged | --range A..B')
    return 2
  }
  if (problems.length) {
    console.error(`docs gate: every code change needs its documentation (AGENTS.md, "Release and documentation flow").\n- ${problems.join('\n- ')}`)
    return 1
  }
  return 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2))
