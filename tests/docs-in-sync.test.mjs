// Documentation contract: a version bump is not done until the docs say so.
//
// These tests read the manifest and the docs (not the plugin source). They fail when
// `desktop-plugin/plugin.yaml` moves to a version that CHANGELOG.md, PROJECT.md or the
// catalogue reference copy do not yet describe. See "Release and documentation flow"
// in AGENTS.md.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const field = (yaml, key) => yaml.match(new RegExp(`^${key}:\\s*"?([^"\\n]+)"?\\s*$`, 'm'))?.[1]?.trim()

const manifestVersion = field(read('desktop-plugin/plugin.yaml'), 'version')

test('the manifest has a semantic version', () => {
  // SemVer 2.0 section 9: a pre-release identifier may contain hyphens (3.0.0-dev).
  assert.match(manifestVersion ?? '', /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/)
})

test('CHANGELOG.md leads with the manifest version, dated', () => {
  const first = read('CHANGELOG.md').match(/^## (\S+) \((\d{4}-\d{2}-\d{2})\)/m)
  assert.ok(first, 'CHANGELOG.md has at least one dated version heading')
  assert.equal(first[1], manifestVersion, `newest CHANGELOG entry is ${first[1]}, manifest is ${manifestVersion}`)
})

test('PROJECT.md describes the manifest version', () => {
  assert.match(read('PROJECT.md'), new RegExp(`## Features \\(v${manifestVersion.replaceAll('.', '\\.')}\\)`))
})

test('the catalogue reference copy pins the commit that PROJECT.md records as the upstream pin', () => {
  const pin = read('PROJECT.md').match(/Catalogue pin:[^`]*?`([0-9a-f]{7,40})`/)?.[1]
  assert.ok(pin, 'PROJECT.md names the upstream pin first after "Catalogue pin:"')
  const sha = field(read('plugin-catalog/ha-sidebar-navigator.yaml'), 'sha')
  assert.ok(sha.startsWith(pin), `the copy names ${sha.slice(0, 7)}, the upstream pin is ${pin}`)
})

test('the catalogue reference copy carries the manifest version and a full commit pin', () => {
  const entry = read('plugin-catalog/ha-sidebar-navigator.yaml')
  assert.equal(field(entry, 'version'), manifestVersion)
  assert.match(field(entry, 'sha') ?? '', /^[0-9a-f]{40}$/, 'sha is a 40-character lowercase commit hash')
  assert.ok(entry.includes(`/${field(entry, 'sha')}/`), 'the banner URL names the same commit as sha')
})
