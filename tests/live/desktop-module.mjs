// Loads one TypeScript module of the Hermes Desktop source as it is, so a test can run the
// plugin against Desktop's own code. Returns null when there is no checkout.
import { existsSync } from 'node:fs'
import * as nodeModule from 'node:module'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const AGENT_DIR = process.env.HERMES_AGENT_DIR || path.join(homedir(), '.hermes', 'hermes-agent')
const SOURCE = path.join(AGENT_DIR, 'apps', 'desktop', 'src')
// The shared workspace package is not installed next to a source checkout; the module needs only this.
const SHARED = `data:text/javascript,${encodeURIComponent('let n = 0; export const randomUuid = () => `request-${n += 1}`')}`

let hooked = false
function hookDesktopImports() {
  if (hooked) return
  hooked = true
  nodeModule.registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL?.includes('/apps/desktop/src/')) {
        if (specifier === '@hermes/shared') return { url: SHARED, shortCircuit: true }
        if (specifier.startsWith('.')) {
          const file = fileURLToPath(new URL(`${specifier}.ts`, context.parentURL))
          if (existsSync(file)) return { url: pathToFileURL(file).href, shortCircuit: true }
        }
      }
      return next(specifier, context)
    }
  })
}

export async function loadDesktopModule(relative) {
  const file = path.join(SOURCE, relative)
  if (!existsSync(file) || typeof nodeModule.registerHooks !== 'function') return null
  hookDesktopImports()
  return import(pathToFileURL(file).href)
}
