import test from 'node:test'
import assert from 'node:assert/strict'
import { describeBrowseError } from '../desktop-plugin/desktop/plugin.js'

const writer = { connectionId: 'local', mode: 'local', profile: 'writer', targetProfile: 'writer' }

test('browse errors name the profile and surface the backend reason', async t => {
  await t.test('keeps the actionable backend message instead of a generic one', () => {
    const msg = describeBrowseError(
      new Error("Session store schema is unavailable or corrupt. Start or restart this profile's gateway to reconcile it."),
      writer,
      'projects'
    )
    assert.match(msg, /writer/)
    assert.match(msg, /Session store schema is unavailable/)
    assert.match(msg, /projects/i)
  })

  await t.test('accepts plain string and {message}/{detail} shaped rejections', () => {
    assert.match(describeBrowseError('boom', writer, 'sessions'), /boom/)
    assert.match(describeBrowseError({ detail: 'store busy' }, writer, 'sessions'), /store busy/)
    assert.match(describeBrowseError({ message: 'offline' }, writer, 'sessions'), /offline/)
  })

  await t.test('falls back to a generic line when no reason is available', () => {
    for (const bad of [undefined, null, {}, new Error('   ')]) {
      const msg = describeBrowseError(bad, writer, 'projects')
      assert.match(msg, /writer/)
      assert.ok(msg.length > 10)
    }
  })

  await t.test('long reasons are truncated so the sidebar stays readable', () => {
    const msg = describeBrowseError(new Error('x'.repeat(2000)), writer, 'projects')
    assert.ok(msg.length < 400, `length ${msg.length}`)
  })

  await t.test('works without a route', () => {
    assert.match(describeBrowseError(new Error('nope'), null, 'projects'), /nope/)
  })
})
