// Records which hooks a component calls, in order, during one render. React
// requires the same hooks in the same order on every render of a component; the
// stubbed hooks report here so a test can prove that without a DOM.
const calls = []
let missingStoreReads = 0

export function recordHook(name, argument) {
  calls.push(name)
  // The real useValue is nanostores' useStore and throws when given no store.
  if (name === 'useValue' && argument == null) missingStoreReads += 1
}

export function hookSequence(render) {
  calls.length = 0
  missingStoreReads = 0
  render()
  return calls.splice(0)
}

// useValue calls with no store during the last hookSequence() render.
export const storeReadsWithoutStore = () => missingStoreReads
