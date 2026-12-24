import { recordHook } from './hook-counter.mjs'
// Effects do not run unless a test opts in (setEffectRunner), so existing tests
// keep seeing first-render output only.
let effectRunner = null
export function setEffectRunner(runner) {
  effectRunner = runner
}
export const useEffect = (effect, deps) => {
  recordHook('useEffect')
  if (effectRunner) effectRunner(effect, deps)
}
export const useRef = value => {
  recordHook('useRef')
  return { current: value }
}
// State keeps its initial value unless a test maps it (setStateRunner), e.g. to render a
// dialog as open or an input as filled.
let stateRunner = null
export function setStateRunner(runner) {
  stateRunner = runner
}
// State does not persist unless a test opts in: `renderWith(slots, render)` renders with one
// mounted component's state slots (start with []), so a setter call is seen on the next
// render, as in React. Without it, every render is a first render.
let stateSlots = null
let stateIndex = 0
export function renderWith(slots, render) {
  const priorSlots = stateSlots
  const priorIndex = stateIndex
  stateSlots = slots
  stateIndex = 0
  try {
    return render()
  } finally {
    stateSlots = priorSlots
    stateIndex = priorIndex
  }
}
export const useState = initial => {
  recordHook('useState')
  if (stateSlots) {
    const slots = stateSlots
    const index = stateIndex++
    if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
    return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }]
  }
  const value = typeof initial === 'function' ? initial() : initial
  return [stateRunner ? stateRunner(value) : value, () => {}]
}
