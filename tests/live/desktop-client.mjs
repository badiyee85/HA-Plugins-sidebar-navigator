// Desktop's side of the shared (canonical) wire for a test: Desktop's OWN protocol class prepares each request and
// reads each answer, and the REAL gateway process answers it. The one part that is written again here is
// `dispatchRequest` of apps/desktop/src/api/client.ts: a branch or a move resumes a chat that this window does not hold.
import { loadDesktopModule } from './desktop-module.mjs'

const ATTACH_FIRST = { 'session.branch_stored': 'parent_session_id', 'session.workspace.move': 'session_key' }

export async function desktopOn(gw) {
  const desktop = await loadDesktopModule('api/canonical-protocol.ts')
  if (!desktop) return null
  const protocol = new desktop.CanonicalDesktopProtocol()
  const attached = new Set()
  const request = async (method, params) => {
    const parent = params[ATTACH_FIRST[method]]
    if (parent && !attached.has(parent)) await request('session.resume', { session_id: parent, omit_messages: true })
    const prepared = protocol.prepare(method, params)
    try {
      const result = protocol.result(method, prepared, await gw.call(protocol.wire(method, prepared), prepared))
      if (method === 'session.resume' || method === 'session.create') attached.add(result.session_id)
      return result
    } catch (error) {
      protocol.failure(prepared, error)
      throw error
    }
  }
  return request
}
